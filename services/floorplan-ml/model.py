"""Multi-task floor-plan segmentation models (walls, junctions, openings, rooms)."""

from __future__ import annotations

import torch
import torch.nn as nn
import torch.nn.functional as F


class ConvBlock(nn.Module):
    """Double 3x3 convolution block with BatchNorm and ReLU."""

    def __init__(self, in_ch: int, out_ch: int) -> None:
        super().__init__()
        self.net = nn.Sequential(
            nn.Conv2d(in_ch, out_ch, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(out_ch),
            nn.ReLU(inplace=True),
            nn.Conv2d(out_ch, out_ch, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(out_ch),
            nn.ReLU(inplace=True),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net(x)


def _match(src: torch.Tensor, ref: torch.Tensor) -> torch.Tensor:
    if src.shape[-2:] != ref.shape[-2:]:
        return F.interpolate(src, size=ref.shape[-2:], mode="bilinear", align_corners=False)
    return src


class FloorPlanMultiTaskUNet(nn.Module):
    """
    Lightweight UNet predicting 4 task heads simultaneously:
      - walls:     1 channel (binary wall mask)
      - junctions: 4 channels (corner/junction heatmaps)
      - openings:  2 channels (door, window masks)
      - rooms:     7 channels (background, living, kitchen, bedroom, bathroom, dining, circulation)
    """

    NUM_ROOM_CLASSES = 7

    def __init__(self, in_channels: int = 3, base_channels: int = 48) -> None:
        super().__init__()
        c1, c2, c3, c4 = base_channels, base_channels * 2, base_channels * 4, base_channels * 8

        self.enc1 = ConvBlock(in_channels, c1)
        self.enc2 = ConvBlock(c1, c2)
        self.enc3 = ConvBlock(c2, c3)
        self.enc4 = ConvBlock(c3, c4)
        self.pool = nn.MaxPool2d(2)

        self.up3 = nn.ConvTranspose2d(c4, c3, kernel_size=2, stride=2)
        self.dec3 = ConvBlock(c4, c3)
        self.up2 = nn.ConvTranspose2d(c3, c2, kernel_size=2, stride=2)
        self.dec2 = ConvBlock(c3, c2)
        self.up1 = nn.ConvTranspose2d(c2, c1, kernel_size=2, stride=2)
        self.dec1 = ConvBlock(c2, c1)

        self.wall_head = nn.Conv2d(c1, 1, kernel_size=1)
        self.junction_head = nn.Conv2d(c1, 4, kernel_size=1)
        self.opening_head = nn.Conv2d(c1, 2, kernel_size=1)
        self.room_head = nn.Conv2d(c1, self.NUM_ROOM_CLASSES, kernel_size=1)

    def forward(self, x: torch.Tensor) -> dict[str, torch.Tensor]:
        e1 = self.enc1(x)
        e2 = self.enc2(self.pool(e1))
        e3 = self.enc3(self.pool(e2))
        e4 = self.enc4(self.pool(e3))

        d3 = self.dec3(torch.cat([_match(self.up3(e4), e3), e3], dim=1))
        d2 = self.dec2(torch.cat([_match(self.up2(d3), e2), e2], dim=1))
        d1 = self.dec1(torch.cat([_match(self.up1(d2), e1), e1], dim=1))

        return {
            "walls": self.wall_head(d1),
            "junctions": self.junction_head(d1),
            "openings": self.opening_head(d1),
            "rooms": self.room_head(d1),
        }


class FloorPlanResNet34UNet(nn.Module):
    """
    Higher-accuracy multi-task UNet using a torchvision ResNet34 encoder.
    Recommended for CubiCasa5k and real-world floor-plan blueprints.
    """

    NUM_ROOM_CLASSES = 7

    def __init__(self, pretrained: bool = True) -> None:
        super().__init__()
        from torchvision.models import ResNet34_Weights, resnet34

        weights = ResNet34_Weights.DEFAULT if pretrained else None
        try:
            backbone = resnet34(weights=weights)
        except Exception:
            backbone = resnet34(weights=None)

        self.stem = nn.Sequential(backbone.conv1, backbone.bn1, backbone.relu)
        self.pool = backbone.maxpool
        self.layer1 = backbone.layer1  # 64 ch, /4
        self.layer2 = backbone.layer2  # 128 ch, /8
        self.layer3 = backbone.layer3  # 256 ch, /16
        self.layer4 = backbone.layer4  # 512 ch, /32

        self.up4 = nn.ConvTranspose2d(512, 256, kernel_size=2, stride=2)
        self.dec4 = ConvBlock(512, 256)
        self.up3 = nn.ConvTranspose2d(256, 128, kernel_size=2, stride=2)
        self.dec3 = ConvBlock(256, 128)
        self.up2 = nn.ConvTranspose2d(128, 64, kernel_size=2, stride=2)
        self.dec2 = ConvBlock(128, 64)
        self.up1 = nn.ConvTranspose2d(64, 64, kernel_size=2, stride=2)
        self.dec1 = ConvBlock(128, 64)
        self.up0 = nn.ConvTranspose2d(64, 32, kernel_size=2, stride=2)
        self.dec0 = ConvBlock(32, 32)

        self.wall_head = nn.Conv2d(32, 1, kernel_size=1)
        self.junction_head = nn.Conv2d(32, 4, kernel_size=1)
        self.opening_head = nn.Conv2d(32, 2, kernel_size=1)
        self.room_head = nn.Conv2d(32, self.NUM_ROOM_CLASSES, kernel_size=1)

    def forward(self, x: torch.Tensor) -> dict[str, torch.Tensor]:
        s0 = self.stem(x)
        e1 = self.layer1(self.pool(s0))
        e2 = self.layer2(e1)
        e3 = self.layer3(e2)
        e4 = self.layer4(e3)

        d4 = self.dec4(torch.cat([_match(self.up4(e4), e3), e3], dim=1))
        d3 = self.dec3(torch.cat([_match(self.up3(d4), e2), e2], dim=1))
        d2 = self.dec2(torch.cat([_match(self.up2(d3), e1), e1], dim=1))
        d1 = self.dec1(torch.cat([_match(self.up1(d2), s0), s0], dim=1))
        d0 = self.dec0(_match(self.up0(d1), x))

        return {
            "walls": self.wall_head(d0),
            "junctions": self.junction_head(d0),
            "openings": self.opening_head(d0),
            "rooms": self.room_head(d0),
        }


def build_model(backbone: str = "resnet34", pretrained: bool = True) -> nn.Module:
    if backbone == "unet":
        return FloorPlanMultiTaskUNet()
    if backbone == "resnet34":
        return FloorPlanResNet34UNet(pretrained=pretrained)
    raise ValueError(f"Unsupported backbone: {backbone}")
